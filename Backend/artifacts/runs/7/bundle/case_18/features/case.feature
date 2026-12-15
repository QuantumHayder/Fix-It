Feature: Verify 'Signup / Login' link navigates to correct page
  Scenario: Verify 'Signup / Login' link navigates to correct page
    Given I am on the page
    When I click the 'Signup / Login' link
    Then I should be redirected to 'https://automationexercise.com/login'