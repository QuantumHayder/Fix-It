Feature: Verify the 'Products' link navigates to the correct page
  Scenario: Verify the 'Products' link navigates to the correct page
    Given I am on the page
    When I click the 'Products' link
    Then I should be redirected to the products page https://automationexercise.com/products and see the title 'Products'.