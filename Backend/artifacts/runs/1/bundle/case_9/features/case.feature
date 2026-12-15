Feature: Check if the 'Products' link navigates to the correct page
  Scenario: Check if the 'Products' link navigates to the correct page
    Given I navigate to the website
    When I click the "Products" link
    Then I should be redirected to the products page with the title 'Products'